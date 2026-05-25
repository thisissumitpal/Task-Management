import Task from '../models/Task.js';
import User from '../models/User.js';


export const getTasks = async (req, res, next) => {
  try {
    const { search, status, assignee, priority, sortBy, sortOrder = 'asc', page = 1, limit = 100 } = req.query;

  
    let query = {};
    if (req.user.role !== 'Admin') {
      query.$or = [
        { createdBy: req.user.id },
        { assignee: req.user.id }
      ];
    }

    
    if (search) {
      query.title = { $regex: search, $options: 'i' };
    }
    if (status) {
      query.status = status;
    }
    if (assignee) {
      query.assignee = assignee === 'null' ? null : assignee;
    }
    if (priority) {
      query.priority = priority;
    }

   
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skipNum = (pageNum - 1) * limitNum;

  
    let sortQuery = { createdAt: -1 }; 
    if (sortBy) {
      sortQuery = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };
    }

    
    const tasks = await Task.find(query)
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role')
      .sort(sortQuery)
      .skip(skipNum)
      .limit(limitNum);

    const total = await Task.countDocuments(query);

    res.status(200).json({
      success: true,
      count: tasks.length,
      pagination: {
        total,
        page: pageNum,
        pages: Math.ceil(total / limitNum),
      },
      data: tasks,
    });
  } catch (error) {
    next(error);
  }
};


export const getTaskById = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role')
      .populate({
        path: 'comments',
        populate: {
          path: 'user',
          select: 'name email role',
        },
      });

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

   
    if (
      req.user.role !== 'Admin' &&
      task.createdBy.toString() !== req.user.id &&
      (!task.assignee || task.assignee._id.toString() !== req.user.id)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to view this task',
      });
    }

    res.status(200).json({
      success: true,
      data: task,
    });
  } catch (error) {
    next(error);
  }
};


export const createTask = async (req, res, next) => {
  try {
    const { title, description, status, priority, dueDate, labels } = req.body;

    // Sanitize assignee: convert invalid values to null before Mongoose casts
    let { assignee } = req.body;
    if (!assignee || assignee === 'undefined' || assignee === 'null' || assignee === '') {
      assignee = null;
    }

    // Role-based rule: Only Admin can assign tasks to other users
    if (assignee && assignee !== req.user.id && req.user.role !== 'Admin') {
      return res.status(403).json({
        success: false,
        message: 'Only Administrators can assign tasks to other users',
      });
    }

    const task = await Task.create({
      title,
      description,
      assignee: assignee || null,
      status: status || 'Todo',
      priority: priority || 'Medium',
      dueDate: dueDate || null,
      labels: labels || [],
      createdBy: req.user.id,
    });

    const populatedTask = await Task.findById(task._id)
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role');

    res.status(201).json({
      success: true,
      data: populatedTask,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update an existing task
// @route   PUT /api/tasks/:id
// @access  Private
export const updateTask = async (req, res, next) => {
  try {
    let task = await Task.findById(req.params.id);

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    const isCreator = task.createdBy.toString() === req.user.id;
    const isAssignee = task.assignee && task.assignee.toString() === req.user.id;
    const isAdmin = req.user.role === 'Admin';

    // Authorization check
    if (!isAdmin && !isCreator && !isAssignee) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to update this task',
      });
    }

    const updateData = {};

    if (isAdmin || isCreator) {
    
      const allowedFields = ['title', 'description', 'status', 'priority', 'dueDate', 'labels'];
      allowedFields.forEach((field) => {
        if (req.body[field] !== undefined) {
          updateData[field] = req.body[field];
        }
      });

      // Handle assignee updates
      if (req.body.assignee !== undefined) {
        let newAssignee = req.body.assignee;
        // Sanitize: convert invalid values to null
        if (!newAssignee || newAssignee === 'undefined' || newAssignee === 'null' || newAssignee === '') {
          newAssignee = null;
        }
        if (!isAdmin && newAssignee && newAssignee !== req.user.id) {
          return res.status(403).json({
            success: false,
            message: 'Only Administrators can assign tasks to other users',
          });
        }
        updateData.assignee = newAssignee;
      }
    } else if (isAssignee) {
      // Member is only assignee, not creator - CAN ONLY update status
      if (req.body.status !== undefined) {
        updateData.status = req.body.status;
      } else {
        return res.status(403).json({
          success: false,
          message: 'As assignee, you can only update the status of this task',
        });
      }
    }

    task = await Task.findByIdAndUpdate(req.params.id, updateData, {
      new: true,
      runValidators: true,
    })
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role');

    res.status(200).json({
      success: true,
      data: task,
    });
  } catch (error) {
    next(error);
  }
};


export const deleteTask = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id);

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    
    if (req.user.role !== 'Admin' && task.createdBy.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Only the creator or an Administrator can delete this task',
      });
    }

    await task.deleteOne();

    res.status(200).json({
      success: true,
      message: 'Task deleted successfully',
    });
  } catch (error) {
    next(error);
  }
};


export const getDashboardMetrics = async (req, res, next) => {
  try {
    // Determine context: Admin views all, Member views assigned/created
    let scopeQuery = {};
    if (req.user.role !== 'Admin') {
      scopeQuery.$or = [
        { createdBy: req.user.id },
        { assignee: req.user.id }
      ];
    }

    // Fetch tasks based on scope to aggregate
    const allScopedTasks = await Task.find(scopeQuery);
    const totalTasks = allScopedTasks.length;

    // Tasks by status
    const statusCounts = {
      Todo: 0,
      'In Progress': 0,
      Review: 0,
      Done: 0
    };

    // Tasks by priority
    const priorityCounts = {
      Low: 0,
      Medium: 0,
      High: 0,
      Critical: 0
    };

    let completedCount = 0;
    let assignedToMeCount = 0;

    allScopedTasks.forEach((task) => {
      // Aggregate status
      if (statusCounts[task.status] !== undefined) {
        statusCounts[task.status]++;
      }
      if (task.status === 'Done') {
        completedCount++;
      }

      // Aggregate priority
      if (priorityCounts[task.priority] !== undefined) {
        priorityCounts[task.priority]++;
      }

      // Tasks assigned to current user
      if (task.assignee && task.assignee.toString() === req.user.id) {
        assignedToMeCount++;
      }
    });

    const completedPercentage = totalTasks > 0 ? Math.round((completedCount / totalTasks) * 100) : 0;

    // Extra details: fetch recent 5 tasks for this user
    const recentTasks = await Task.find(scopeQuery)
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role')
      .sort({ updatedAt: -1 })
      .limit(5);

    res.status(200).json({
      success: true,
      data: {
        totalTasks,
        completedTasks: completedCount,
        completedPercentage,
        assignedToMe: assignedToMeCount,
        byStatus: statusCounts,
        byPriority: priorityCounts,
        recentTasks,
      },
    });
  } catch (error) {
    next(error);
  }
};
